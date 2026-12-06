import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { QueryRunner } from 'typeorm';
import { context as analyticsContext, runSpecs, services } from '../../analytics/__tests__/analytics-test-helpers';
import { AiBusinessRecordMutationSupportService } from '../mutation/ai-business-record-mutation-support.service';
import { AiExecutionContextWithManager } from '../ai.types';
import { budgetService } from '../../spend/__tests__/budget-lines.fixtures';
import { seedCompany } from '../../spend/__tests__/cost-center.fixtures';
import { inRolledBackTransaction, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

// Kad's preview of a budget line write shows its linked fields (lot B3 of 26.12.2), as the write
// gate will decide them (`spend/item-linked-fill.ts`): a creation lists the fields it fills and
// those it gives otherwise than their value expects; an update lists the empty fields the new value
// fills and those that keep another value. The card words both in the person's language; the
// execution leaves the filling to the gate, which writes what the card said.

function mutationSupport(runner: QueryRunner): any {
  const none = {} as any;
  return new AiBusinessRecordMutationSupportService(
    none, none, budgetService(runner), none, none, none, none, none, none, none, none, none, none,
  );
}

function aiContext(runner: QueryRunner, tenantId: string): AiExecutionContextWithManager {
  return {
    tenantId, userId: null as any, isPlatformHost: false, surface: 'chat', authMethod: 'jwt', conversationId: 'linked-values-spec', manager: runner.manager,
  } as AiExecutionContextWithManager;
}

/** The card of a prepared preview, in `language`. */
function card(support: any, prepared: any, language: 'en' | 'fr') {
  return support.presentPreview({
    id: 'preview-linked', status: 'pending', tool_name: prepared.mutationInput.action === 'create' ? 'create_business_record' : 'update_business_record',
    target_entity_type: 'budget_lines', target_entity_id: prepared.targetEntityId,
    mutation_input: prepared.mutationInput, current_values: prepared.currentValues, error_message: null,
  }, language).changes;
}

async function testPreview() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'ai-linked');
    await seedCompany(runner, tenantId, 'Linked company');
    const { axes, values, linked } = services(runner.manager);
    const ctx = analyticsContext(runner.manager, tenantId);
    const orders = await axes.create({ code: 'orders', name: 'Orders' }, ctx);
    const activity = await axes.create({ code: 'activity', name: 'Activity' }, ctx);
    const projects = await values.create({ axis_id: activity.id, name: 'Projects' }, null, ctx);
    const operations = await values.create({ axis_id: activity.id, name: 'Operations' }, null, ctx);
    const order1 = await values.create({ axis_id: orders.id, name: 'OI-100' }, null, ctx);
    const runBuild = await linked.addField(orders.id, { field: 'run_build' }, ctx);
    const activityField = await linked.addField(orders.id, { field: 'dimension', target_axis_id: activity.id }, ctx);
    await linked.setValueLink(order1.id, runBuild.id, { run_build: 'run' }, ctx);
    await linked.setValueLink(order1.id, activityField.id, { target_category_id: projects.id }, ctx);

    const support = mutationSupport(runner);
    const ai = aiContext(runner, tenantId);
    const fields = {
      nature: 'opex', product_name: 'Kad line', paying_company: 'Linked company', account: '6000', currency: 'EUR', effective_start: '2026-01-01',
    };

    // A creation on OI-100 that gives build: the activity is filled, run or build is a difference.
    const create = await support.prepareCreatePreview(ai, { entity_type: 'budget_lines', fields: { ...fields, 'analytics:orders': 'OI-100', run_build: 'build' } });
    assert.deepEqual(create.mutationInput.linked_values, {
      filled: [{ field: 'dimension', name: 'Activity', value: 'Projects', source: 'OI-100' }],
      different: [{ field: 'run_build', name: null, value: 'run', source: 'OI-100', actual: 'build' }],
    });
    const created = card(support, create, 'fr');
    assert.equal(created.linked_values_filled?.to, 'Activity: Projects');
    assert.equal(created.linked_values_different?.to, 'Run ou build: Build (OI-100 → Run)');

    // An update of a line on Operations without run or build to OI-100: run or build is filled, the activity kept.
    const line = await budgetService(runner).create(
      { nature: 'opex', product_name: 'Stored line', paying_company_id: (await runner.query(`SELECT id FROM companies WHERE tenant_id = $1`, [tenantId]))[0].id,
        account_id: (await runner.query(`SELECT id FROM accounts WHERE tenant_id = $1`, [tenantId]))[0].id, currency: 'EUR', effective_start: '2026-01-01',
        run_build: null, analytics_values: { [activity.id]: operations.id } },
      undefined, { manager: runner.manager },
    );
    const update = await support.prepareUpdatePreview(ai, { entity_type: 'budget_lines', ref: line.id, fields: { 'analytics:orders': 'OI-100' } });
    assert.deepEqual(update.mutationInput.linked_values, {
      filled: [{ field: 'run_build', name: null, value: 'run', source: 'OI-100' }],
      different: [{ field: 'dimension', name: 'Activity', value: 'Projects', source: 'OI-100', actual: 'Operations' }],
    });
    const updated = card(support, update, 'en');
    assert.equal(updated.linked_values_filled?.to, 'Run or build: Run');
    assert.equal(updated.linked_values_different?.to, 'Activity: Operations (OI-100 → Projects)');

    // A write that sets no value that fills says nothing.
    const plain = await support.prepareUpdatePreview(ai, { entity_type: 'budget_lines', ref: line.id, fields: { notes: 'Plain' } });
    assert.equal(plain.mutationInput.linked_values, undefined);
  });
}

/** The preview as stored, for the approval (`AiMutationPreview`). */
function stored(prepared: any, toolName: string): any {
  return {
    id: '00000000-0000-4000-8000-0000000000b3', status: 'pending', tool_name: toolName, conversation_id: 'linked-values-spec',
    target_entity_type: 'budget_lines', target_entity_id: prepared.targetEntityId,
    mutation_input: prepared.mutationInput, current_values: prepared.currentValues, error_message: null,
  };
}

/**
 * The approval writes what the card said: the fields filled, those kept; a required target dimension
 * filled counts at the card as at the write; a plan changed since the card (another linked value, a
 * target filled meanwhile) is refused as a drift (409).
 */
async function testApproval() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'ai-linked-run');
    await seedCompany(runner, tenantId, 'Linked company');
    const { axes, values, linked } = services(runner.manager);
    const ctx = analyticsContext(runner.manager, tenantId);
    const orders = await axes.create({ code: 'orders', name: 'Orders' }, ctx);
    const activity = await axes.create({ code: 'activity', name: 'Activity' }, ctx);
    await runner.query(`UPDATE analytics_axes SET required = true WHERE tenant_id = $1 AND id = $2`, [tenantId, activity.id]);
    const projects = await values.create({ axis_id: activity.id, name: 'Projects' }, null, ctx);
    const operations = await values.create({ axis_id: activity.id, name: 'Operations' }, null, ctx);
    const order1 = await values.create({ axis_id: orders.id, name: 'OI-100' }, null, ctx);
    const runBuild = await linked.addField(orders.id, { field: 'run_build' }, ctx);
    const activityField = await linked.addField(orders.id, { field: 'dimension', target_axis_id: activity.id }, ctx);
    await linked.setValueLink(order1.id, runBuild.id, { run_build: 'run' }, ctx);
    await linked.setValueLink(order1.id, activityField.id, { target_category_id: projects.id }, ctx);
    const support = mutationSupport(runner);
    const ai = aiContext(runner, tenantId);
    const fields = { nature: 'opex', paying_company: 'Linked company', account: '6000', currency: 'EUR', effective_start: '2026-01-01' };
    const lineOf = async (name: string) => (await runner.query(
      `SELECT i.id::text AS id, i.run_build, v.category_id::text AS activity
         FROM spend_items i LEFT JOIN spend_item_analytics_values v ON v.tenant_id = i.tenant_id AND v.item_id = i.id AND v.axis_id = $3
        WHERE i.tenant_id = $1 AND i.product_name = $2`, [tenantId, name, activity.id]))[0];

    // Activity is required and given by no field: OI-100 fills it, at the card and at the write.
    const create = await support.prepareCreatePreview(ai, { entity_type: 'budget_lines', fields: { ...fields, product_name: 'Created by Kad', 'analytics:orders': 'OI-100' } });
    assert.equal(card(support, create, 'en').linked_values_filled?.to, 'Run or build: Run, Activity: Projects');
    await support.executePreview(ai, stored(create, 'create_business_record'));
    const created = await lineOf('Created by Kad');
    assert.deepEqual([created.run_build, created.activity], ['run', projects.id], 'written as the card said');

    // An update card fills the empty run or build; the linked value changes before the approval: 409, nothing written.
    await runner.query(`UPDATE spend_items SET run_build = NULL WHERE tenant_id = $1 AND id = $2`, [tenantId, created.id]);
    const update = await support.prepareUpdatePreview(ai, { entity_type: 'budget_lines', ref: created.id, fields: { 'analytics:orders': null } });
    assert.equal(update.mutationInput.linked_plan, undefined, 'clearing fills nothing');
    const moved = await support.prepareUpdatePreview(ai, { entity_type: 'budget_lines', ref: created.id, fields: { notes: 'Plain' } });
    assert.equal(moved.mutationInput.linked_plan, undefined);
    await runner.query(`DELETE FROM spend_item_analytics_values WHERE tenant_id = $1 AND item_id = $2 AND axis_id = $3`, [tenantId, created.id, orders.id]);
    const refill = await support.prepareUpdatePreview(ai, { entity_type: 'budget_lines', ref: created.id, fields: { 'analytics:orders': 'OI-100' } });
    assert.equal(card(support, refill, 'en').linked_values_filled?.to, 'Run or build: Run');
    await linked.setValueLink(order1.id, runBuild.id, { run_build: 'build' }, ctx);
    await assert.rejects(() => support.executePreview(ai, stored(refill, 'update_business_record')), /Linked fields changed after the preview was created/);
    assert.equal((await lineOf('Created by Kad')).run_build, null, 'nothing written');

    // A target filled by someone after the card: the card would have filled it, the approval refuses.
    await linked.setValueLink(order1.id, runBuild.id, { run_build: 'run' }, ctx);
    const again = await support.prepareUpdatePreview(ai, { entity_type: 'budget_lines', ref: created.id, fields: { 'analytics:orders': 'OI-100' } });
    await runner.query(`UPDATE spend_items SET run_build = 'build' WHERE tenant_id = $1 AND id = $2`, [tenantId, created.id]);
    await assert.rejects(() => support.executePreview(ai, stored(again, 'update_business_record')), /Linked fields changed after the preview was created/);

    // Unchanged since the card: the approval writes it, the activity held kept.
    await runner.query(`UPDATE spend_items SET run_build = NULL WHERE tenant_id = $1 AND id = $2`, [tenantId, created.id]);
    await runner.query(`UPDATE spend_item_analytics_values SET category_id = $4 WHERE tenant_id = $1 AND item_id = $2 AND axis_id = $3`, [tenantId, created.id, activity.id, operations.id]);
    const last = await support.prepareUpdatePreview(ai, { entity_type: 'budget_lines', ref: created.id, fields: { 'analytics:orders': 'OI-100' } });
    await support.executePreview(ai, stored(last, 'update_business_record'));
    const updated = await lineOf('Created by Kad');
    assert.deepEqual([updated.run_build, updated.activity], ['run', operations.id], 'run or build filled, the activity held kept');
  });
}

runSpecs('ai-budget-line-linked-values.integration.spec', [testPreview, testApproval]).catch((err) => {
  console.error(err);
  process.exit(1);
});
